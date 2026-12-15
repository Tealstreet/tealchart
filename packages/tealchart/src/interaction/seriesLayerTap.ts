// Plot-tap layering (TEAL-531), shared by web clicks and native taps: an empty point changes
// nothing, a candle alone raises candles, a trade label or line alone raises trades, and on
// both the order stays and whichever is on top receives the tap.

export type SeriesLayerTapOwner = 'trades' | 'series' | 'none';

export interface SeriesLayerTap {
  owner: SeriesLayerTapOwner;
  tradeLinesInFront: boolean;
}

export function resolveSeriesLayerTap(
  onTradeTarget: boolean,
  onCandle: boolean,
  tradeLinesInFront: boolean,
): SeriesLayerTap {
  'worklet';
  if (onTradeTarget && onCandle) return { owner: tradeLinesInFront ? 'trades' : 'series', tradeLinesInFront };
  if (onTradeTarget) return { owner: 'trades', tradeLinesInFront: true };
  if (onCandle) return { owner: 'series', tradeLinesInFront: false };
  return { owner: 'none', tradeLinesInFront };
}

export interface CandleHitGeometry {
  centerX: number;
  bodyWidth: number;
  highY: number;
  lowY: number;
}

// The candle's column: body width, from high to low, covering body and wick. A flat candle
// still paints one pixel, so it keeps one pixel of height.
export function isPointOnCandle(x: number, y: number, candle: CandleHitGeometry): boolean {
  'worklet';
  const top = Math.min(candle.highY, candle.lowY);
  const bottom = Math.max(top + 1, candle.highY, candle.lowY);
  return Math.abs(x - candle.centerX) <= candle.bodyWidth / 2 && y >= top && y <= bottom;
}
