import { describe, expect, it } from 'vitest';

import {
  BRACKET_SCALE_COUNTS,
  buildBracketScaleLadder,
  getBracketScaleCountRefusal,
  isBracketScaleSelected,
  resolveBracketScaleGrabbers,
} from './bracketScale';

const config = { size: 1.003, lotSize: 0.001, tickSize: 0.1, minSize: 0.001 };

describe('buildBracketScaleLadder', () => {
  it.each(BRACKET_SCALE_COUNTS)('splits the whole position across %i orders', (count) => {
    const { legs, refusal } = buildBracketScaleLadder(config, count, 100, 110);
    expect(refusal).toBeNull();
    expect(legs).toHaveLength(count);
    expect(legs.reduce((sum, leg) => sum + Math.round(leg.size / 0.001), 0)).toBe(1003);
    expect(Math.max(...legs.map((l) => l.size)) - Math.min(...legs.map((l) => l.size))).toBeLessThan(0.0011);
    expect(legs[legs.length - 1].price).toBe(110);
    if (count > 1) expect(legs[0].price).toBe(100);
  });

  it('places a single order at the release price', () => {
    expect(buildBracketScaleLadder(config, 1, 100, 104.26).legs).toEqual([{ price: 104.3, size: 1.003 }]);
  });

  it('spaces prices evenly in either direction', () => {
    expect(buildBracketScaleLadder(config, 5, 110, 100).legs.map((l) => l.price)).toEqual([110, 107.5, 105, 102.5, 100]);
  });

  it('never exceeds a size that is off the lot step', () => {
    const { legs } = buildBracketScaleLadder({ ...config, size: 0.0309 }, 10, 100, 110);
    expect(legs.reduce((sum, leg) => sum + Math.round(leg.size / 0.001), 0)).toBe(30);
  });

  it('keeps a size that only floating point puts under a whole lot', () => {
    expect(buildBracketScaleLadder({ size: 0.3, lotSize: 0.1, tickSize: 1 }, 1, 5, 5).legs[0].size).toBe(0.3);
  });

  it('refuses a range with fewer price steps than orders, and never repeats a price', () => {
    expect(buildBracketScaleLadder(config, 10, 100, 100.8)).toEqual({ legs: [], refusal: 'tooClose' });
    const { legs } = buildBracketScaleLadder(config, 10, 100, 100.9);
    expect(new Set(legs.map((l) => l.price)).size).toBe(10);
    expect(buildBracketScaleLadder(config, 2, 100, 100).refusal).toBe('tooClose');
  });

  it('refuses non-positive prices', () => {
    expect(buildBracketScaleLadder(config, 2, 1, -1).refusal).toBe('invalid');
  });

  it('handles steps that are not powers of ten', () => {
    const { legs } = buildBracketScaleLadder({ size: 35, lotSize: 5, tickSize: 0.25 }, 2, 10, 11);
    expect(legs).toEqual([{ price: 10, size: 20 }, { price: 11, size: 15 }]);
  });
});

describe('the size invariant', () => {
  it.each([1_000_000, 50_000_000])('never rounds %i lots up to one the position does not have', (lots) => {
    const { legs } = buildBracketScaleLadder({ size: lots - 0.0005, lotSize: 1, tickSize: 1 }, 10, 100, 200);
    expect(legs.reduce((sum, leg) => sum + leg.size, 0)).toBe(lots - 1);
  });
});

describe('the market side of the ladder', () => {
  const config = { size: 1, lotSize: 0.01, tickSize: 0.5 };
  const refusal = (side: 'tp' | 'sl', isLong: boolean, first: number, second: number, price: number | null, count = 5) =>
    buildBracketScaleLadder(config, count, first, second, { side, isLong, price });

  it.each([
    ['long TP', 'tp', true, 1],
    ['short SL', 'sl', false, 1],
    ['long SL', 'sl', true, -1],
    ['short TP', 'tp', false, -1],
  ] as const)('refuses the whole %s ladder when any order is at or past the market', (_name, side, isLong, away) => {
    expect(refusal(side, isLong, 100 + away, 100 + away * 9, 100).legs).toHaveLength(5);
    expect(refusal(side, isLong, 100, 100 + away * 9, 100)).toEqual({ legs: [], refusal: 'wrongSide' });
    expect(refusal(side, isLong, 100 + away * 9, 100 - away, 100)).toEqual({ legs: [], refusal: 'wrongSide' });
  });

  it('judges the tick an order lands on, and only the second price for one order', () => {
    expect(refusal('tp', true, 100.2, 110, 100).refusal).toBe('wrongSide');
    expect(refusal('tp', true, 90, 110, 100, 1).refusal).toBeNull();
  });

  it.each([null, NaN, 0])('refuses nothing against an unknown market (%s)', (price) => {
    expect(refusal('tp', true, 90, 80, price).refusal).toBeNull();
  });
});

describe('the ends of the ladder', () => {
  const config = { size: 1, lotSize: 0.001, tickSize: 0.1 };

  it.each([
    { count: 2, first: 101.2, second: 109.9 },
    { count: 5, first: 101.2, second: 109.9 },
    { count: 10, first: 101.2, second: 109.9 },
    { count: 2, first: 99.3, second: 88.1 },
    { count: 5, first: 99.3, second: 88.1 },
    { count: 10, first: 99.3, second: 88.1 },
  ])('puts order 1 and order $count on the dragged prices $first and $second', ({ count, first, second }) => {
    const { legs } = buildBracketScaleLadder(config, count, first, second);
    expect(legs).toHaveLength(count);
    expect(legs[0].price).toBe(first);
    expect(legs[count - 1].price).toBe(second);
    const step = (second - first) / (count - 1);
    legs.forEach((leg, index) => expect(Math.abs(leg.price - (first + step * index))).toBeLessThanOrEqual(0.05 + 1e-9));
  });

  it('puts the single order on the second price', () => {
    expect(buildBracketScaleLadder(config, 1, 101.2, 109.9).legs).toEqual([{ price: 109.9, size: 1 }]);
  });

  it('rounds the ends to the nearest tick, not into the range', () => {
    const { legs } = buildBracketScaleLadder(config, 5, 101.23, 109.88);
    expect([legs[0].price, legs[4].price]).toEqual([101.2, 109.9]);
  });
});

describe('getBracketScaleCountRefusal', () => {
  it('judges the smallest order against the minimum', () => {
    const small = { size: 0.05, lotSize: 0.001, tickSize: 0.1, minSize: 0.01 };
    expect(BRACKET_SCALE_COUNTS.map((count) => getBracketScaleCountRefusal(small, count))).toEqual([
      null,
      null,
      null,
      'belowMinimum',
    ]);
  });

  it('treats one lot as the minimum when the host names none', () => {
    expect(getBracketScaleCountRefusal({ size: 3, lotSize: 1, tickSize: 1 }, 5)).toBe('belowMinimum');
  });

  it('refuses unusable rules', () => {
    expect(getBracketScaleCountRefusal({ size: NaN, lotSize: 1, tickSize: 1 }, 1)).toBe('invalid');
    expect(getBracketScaleCountRefusal({ size: 1, lotSize: 0, tickSize: 1 }, 1)).toBe('invalid');
  });
});

describe('gesture layout', () => {
  it('selects Scale only to the right of 100%', () => {
    expect(isBracketScaleSelected(27, 0, 300)).toBe(false);
    expect(isBracketScaleSelected(28, 200, 300)).toBe(true);
    expect(isBracketScaleSelected(-200, 0, 300)).toBe(false);
  });

  it('takes less travel only where the chart ends first, and then only sideways', () => {
    expect(isBracketScaleSelected(20, 0, 28)).toBe(false);
    expect(isBracketScaleSelected(16, 10, 24)).toBe(true);
    expect(isBracketScaleSelected(16, 40, 24)).toBe(false);
    expect(isBracketScaleSelected(9, 0, 10)).toBe(false);
  });

  it('keeps the grabbers in order and inside the pane', () => {
    for (const anchor of [0, 250, 500]) {
      const row = resolveBracketScaleGrabbers(anchor, 0, 500, 44);
      expect(row.map((g) => g.count)).toEqual([1, 2, 5, 10]);
      expect(row[0].centerX).toBeGreaterThanOrEqual(22);
      expect(row[3].centerX).toBeLessThanOrEqual(478);
      expect(row[1].centerX - row[0].centerX).toBe(44);
    }
  });
});
