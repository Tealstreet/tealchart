import type { Bar } from '../types';

import { MIN_COUNT_FONT } from './fillMarkerSizing';

/** Between a candle's wick and the tip of an arrow outside it, in px. */
const CANDLE_GAP = 4;
/** Calendar bars differ in length (a month is 28 to 31 days); a longer gap means bars are missing. */
const MAX_BAR_STRETCH = 1.2;

/** One candle in pixels. `high` and `low` swap places on an inverted price scale. */
export interface CandleBox {
  center: number;
  width: number;
  high: number;
  low: number;
}

/** Marks the price of an arrow drawn outside its candle. */
export interface FillPriceDash {
  left: number;
  right: number;
  y: number;
}

export interface FillMarkerPosition {
  x: number;
  tipY: number;
  dash?: FillPriceDash;
}

export interface OutsideCandlePlacement {
  /** Undefined where the chart shows no candle for the fill. */
  candle: CandleBox | undefined;
  /** The other side has an arrow on this candle too, so each dash takes half of it. */
  sharesCandle: boolean;
  /** The user's arrow size. Not the fitted one: that follows positions, and the two could flicker. */
  maxSize: number;
  pane: { top: number; bottom: number };
}

/**
 * Where an arrow goes: its tip on the fill price or, when `outside` is given, beyond
 * the candle's wick with a dash at the price. Without a candle an outside arrow falls
 * back to its price, so it never floats in empty space.
 *
 * A wick can run past the pane's edge while the price is still in view; the arrow then
 * stops at the edge, but never past its own price, where it would point away from it.
 */
export function placeFillMarker(
  side: string,
  x: number,
  priceY: number,
  outside?: OutsideCandlePlacement,
): FillMarkerPosition {
  const candle = outside?.candle;
  if (!outside || !candle || !Number.isFinite(candle.high) || !Number.isFinite(candle.low)) return { x, tipY: priceY };
  const { sharesCandle, maxSize, pane } = outside;
  const { center, width, high, low } = candle;
  const isBuy = side === 'buy';
  const beyondWick = isBuy ? Math.max(high, low) + CANDLE_GAP : Math.min(high, low) - CANDLE_GAP;
  const room = Math.max(maxSize, MIN_COUNT_FONT);
  const insidePane = isBuy
    ? Math.max(priceY, Math.min(beyondWick, pane.bottom - room))
    : Math.min(priceY, Math.max(beyondWick, pane.top + room));
  // A little wider than the candle, but never reaching the next one.
  const reach = width / 2 + Math.min(2, width / 8);
  return {
    x: center,
    tipY: priceY >= pane.top && priceY <= pane.bottom ? insidePane : beyondWick,
    dash: {
      left: sharesCandle && !isBuy ? center : center - reach,
      right: sharesCandle && isBuy ? center : center + reach,
      y: priceY,
    },
  };
}

/** The bar open at `timeMs`, or undefined where the data has none, such as inside a gap. */
export function findFillBar(bars: readonly Bar[], timeMs: number, barIntervalMs: number): Bar | undefined {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (bars[mid].time <= timeMs) low = mid + 1;
    else high = mid;
  }
  const index = low - 1;
  if (index < 0) return undefined;
  const bar = bars[index];
  const next = index + 1 < bars.length ? bars[index + 1].time - bar.time : Infinity;
  const previous = index > 0 ? bar.time - bars[index - 1].time : Infinity;
  // `barIntervalMs` can itself be measured across a gap, so the neighbours may correct it.
  const usual = Math.min(barIntervalMs, next, previous);
  return timeMs - bar.time < (next <= usual * MAX_BAR_STRETCH ? next : usual) ? bar : undefined;
}
