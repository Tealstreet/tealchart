import { describe, expect, it } from 'vitest';

import { normalizeChartViewTarget } from './chartView';

const MINUTE = 60_000;

describe('normalizeChartViewTarget', () => {
  it('leaves a range within the zoom limit alone, small coins and long history included', () => {
    const view = { startTime: 5 * MINUTE, endTime: 65 * MINUTE, priceMin: 1.2e-9, priceMax: 1.3e-9 };
    expect(normalizeChartViewTarget(view, MINUTE)).toEqual(view);
    expect(normalizeChartViewTarget({ startTime: -5 * MINUTE, endTime: MINUTE }, MINUTE)).not.toBeNull();
  });

  it('cuts a longer one to 3000 bars around its middle', () => {
    const view = normalizeChartViewTarget({ startTime: 0, endTime: 10_000 * MINUTE }, MINUTE)!;
    expect(view).toEqual({ startTime: 3_500 * MINUTE, endTime: 6_500 * MINUTE });
  });

  it.each([
    ['text', { startTime: '0', endTime: '60000' }],
    ['an object with a value', { startTime: 0, endTime: { valueOf: (): number => 60_000 } }],
    ['a list', { startTime: [0], endTime: [60_000] }],
    ['an empty price', { startTime: 0, endTime: 60_000, priceMin: null, priceMax: 5 }],
    ['text for a price', { startTime: 0, endTime: 60_000, priceMin: '1', priceMax: '5' }],
    ['nothing', undefined],
    ['null', null],
  ])('refuses %s where a number belongs', (_name, target) => {
    expect(normalizeChartViewTarget(target as never, MINUTE)).toBeNull();
  });

  it('never returns a view that cannot be drawn, whatever comes in', () => {
    const extremes = [0, 1, -1, 1e-300, 1e15, 8.64e15, 1e16, 1e300, 1e308, Infinity, Number.NaN];
    const numbers = [...extremes, ...extremes.map((value) => -value)];
    for (const startTime of numbers) {
      for (const endTime of numbers) {
        for (const intervalMs of [1_000, MINUTE, 30 * 86_400_000, 0, Number.NaN]) {
          const view = normalizeChartViewTarget({ startTime, endTime, priceMin: startTime, priceMax: endTime }, intervalMs);
          if (!view) continue;
          expect(Object.values(view).every(Number.isFinite)).toBe(true);
          expect(view.endTime).toBeGreaterThan(view.startTime);
          expect(view.priceMax!).toBeGreaterThan(view.priceMin!);
        }
      }
    }
  });
});
