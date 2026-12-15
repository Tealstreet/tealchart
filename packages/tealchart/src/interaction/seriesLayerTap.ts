// Plot-tap layering (TEAL-531), shared by web clicks and native taps: an empty point changes
// nothing, a candle alone raises candles, a trade label or axis tag alone raises trades, and on
// both the order stays and whichever is on top receives the tap. A trade line's body (its dashes,
// an editable TP/SL band) is never a trade target: it starts drags only, and a tap there is the
// canvas's, as if the line were not drawn (TEAL-667).

export type SeriesLayerTapOwner = 'trades' | 'series' | 'none';

export interface SeriesLayerTap {
  owner: SeriesLayerTapOwner;
  tradeLinesInFront: boolean;
}

export function resolveSeriesLayerTap(
  onTradeLabel: boolean,
  onCandle: boolean,
  tradeLinesInFront: boolean,
): SeriesLayerTap {
  'worklet';
  if (onTradeLabel && onCandle) return { owner: tradeLinesInFront ? 'trades' : 'series', tradeLinesInFront };
  if (onTradeLabel) return { owner: 'trades', tradeLinesInFront: true };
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
