import { describe, expect, it } from 'vitest';

import { isPointOnCandle, resolveSeriesLayerTap } from './seriesLayerTap';

describe('resolveSeriesLayerTap', () => {
  it.each([
    // onTradeTarget, onCandle, tradeLinesInFront -> owner, tradeLinesInFront
    ['rule 1, trades in front', false, false, true, 'none', true],
    ['rule 1, candles on top', false, false, false, 'none', false],
    ['rule 2', false, true, true, 'series', false],
    ['rule 3', true, false, false, 'trades', true],
    ['rule 4, label on top', true, true, true, 'trades', true],
    ['rule 4, candle on top', true, true, false, 'series', false],
  ] as const)('%s', (_rule, onTradeTarget, onCandle, inFront, owner, nextInFront) => {
    expect(resolveSeriesLayerTap(onTradeTarget, onCandle, inFront)).toEqual({ owner, tradeLinesInFront: nextInFront });
  });
});

describe('isPointOnCandle', () => {
  const candle = { centerX: 50, bodyWidth: 8, highY: 20, lowY: 80 };

  it('covers the candle column from high to low and nothing outside it', () => {
    expect(isPointOnCandle(50, 20, candle)).toBe(true);
    expect(isPointOnCandle(54, 80, candle)).toBe(true);
    expect(isPointOnCandle(50, 19, candle)).toBe(false);
    expect(isPointOnCandle(50, 81, candle)).toBe(false);
    expect(isPointOnCandle(55, 50, candle)).toBe(false);
  });

  it('keeps one pixel of a flat candle', () => {
    expect(isPointOnCandle(50, 41, { ...candle, highY: 40, lowY: 40 })).toBe(true);
  });
});
