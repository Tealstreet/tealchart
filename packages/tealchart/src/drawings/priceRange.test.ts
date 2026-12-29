import { afterEach, describe, expect, it } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import { resolveUserDrawingPriceRangeMetrics, resolveUserDrawingVisualPriceRangeMetrics } from './priceRange';

describe('user drawing price range metrics', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  it('formats signed price and percent changes', () => {
    expect(resolveUserDrawingPriceRangeMetrics(100, 112.5)).toEqual({
      delta: 12.5,
      percent: 12.5,
      label: '+12.50 (+12.50%)',
    });
    expect(resolveUserDrawingPriceRangeMetrics(100, 95)).toEqual({
      delta: -5,
      percent: -5,
      label: '-5.00 (-5.00%)',
    });
  });

  it("shows the price change in the market's decimals, and the percent in two", () => {
    expect(resolveUserDrawingPriceRangeMetrics(0.0001, 0.00015, 0.00001).label).toBe('+0.00005 (+50.00%)');
    expect(resolveUserDrawingPriceRangeMetrics(100, 112, 1).label).toBe('+12 (+12.00%)');
    expect(resolveUserDrawingPriceRangeMetrics(1, 0.999999, 0.0001).label).toBe('0.0000 (0.00%)');
    const [first, second] = [
      { time: 1, price: 1.5 },
      { time: 2, price: 1.2345 },
    ];
    expect(resolveUserDrawingVisualPriceRangeMetrics(first, second, 0.0001).label).toBe('-0.2655 (-17.70%)');
  });

  it('omits percent when the start price is zero', () => {
    expect(resolveUserDrawingPriceRangeMetrics(0, 10)).toEqual({
      delta: 10,
      percent: null,
      label: '+10.00',
    });
  });

  it('omits percent when the start price is negative', () => {
    expect(resolveUserDrawingPriceRangeMetrics(-10, -20)).toEqual({
      delta: -10,
      percent: null,
      label: '-10.00',
    });
    expect(resolveUserDrawingPriceRangeMetrics(-10, 5)).toEqual({
      delta: 15,
      percent: null,
      label: '+15.00',
    });
    expect(resolveUserDrawingVisualPriceRangeMetrics({ time: 1, price: -10 }, { time: 2, price: -20 }).label).toBe(
      '-10.00',
    );
  });

  it('keeps percent for a positive start price whatever the end price', () => {
    expect(resolveUserDrawingPriceRangeMetrics(10, -10).label).toBe('-20.00 (-200.00%)');
  });

  it('does not render rounded negative zero labels', () => {
    expect(resolveUserDrawingPriceRangeMetrics(100, 99.9999)).toMatchObject({
      delta: expect.closeTo(-0.0001),
      percent: expect.closeTo(-0.0001),
      label: '0.00 (0.00%)',
    });
  });

  it('signs visual price range metrics from the first anchor to the second', () => {
    expect(
      resolveUserDrawingVisualPriceRangeMetrics({ time: 1, price: 112.5 }, { time: 2, price: 100 }),
    ).toEqual({
      delta: -12.5,
      percent: -11.11111111111111,
      label: '-12.50 (-11.11%)',
    });
    expect(
      resolveUserDrawingVisualPriceRangeMetrics({ time: 1, price: 100 }, { time: 2, price: 112.5 }),
    ).toEqual({
      delta: 12.5,
      percent: 12.5,
      label: '+12.50 (+12.50%)',
    });
    expect(resolveUserDrawingVisualPriceRangeMetrics({ time: 1, price: 100 }, { time: 2, price: 90 }).label).toBe(
      '-10.00 (-10.00%)',
    );
  });
});
