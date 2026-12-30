/**
 * Live-edge follow — the one rule web (TealchartWidget) and native
 * (useNativeViewportRuntime) apply to every change of the bars in view.
 *
 * A view is FOLLOWING when the newest bar it was last drawn against is inside its
 * time window. When the newest bar advances (a rollover, a resumed stream that
 * skipped bars, a backfill that runs past the live bar), a following view shifts
 * by exactly that advance: the zoom is kept and the newest candle keeps its x, so
 * older candles move left. Anything else — older bars prepended, a tick to the bar
 * in progress, a view scrolled into history — leaves the window where it is.
 *
 * No DOM, React, or Skia dependencies — keep this module pure.
 */

import type { Bar, Viewport, ViewScaleState } from '../types';

import { MAX_HISTORY_BACKFILL_BAR_COUNT } from '../core/historyBackfill';
import { TealchartRenderer } from '../TealchartRenderer';
import { isSubMinuteIntervalMs } from '../utils/intervalMs';
import { DEFAULT_VIEW_SCALE_PRICE_PADDING, restoreViewport } from './viewScale';

/** `TealchartRenderer.calculateViewport`'s empty space after the last candle, as a share of the bars' span. */
export const LIVE_EDGE_RIGHT_PADDING = 0.15;

export function isTimeInViewport(viewport: Viewport | null, time: number | undefined): boolean {
  return Boolean(viewport && time !== undefined && time >= viewport.startTime && time <= viewport.endTime);
}

/** The newest bar is inside the window: the view is following the market. */
export function isViewportAtLiveEdge(viewport: Viewport | null, bars: readonly Bar[]): boolean {
  return isTimeInViewport(viewport, bars[bars.length - 1]?.time);
}

/**
 * The window a following view moves to when the newest bar goes from
 * `previousNewestTime` to `newestTime`, or null when it stays put. The caller
 * refits the price axis in auto scale mode.
 */
export function followLiveEdge(
  viewport: Viewport,
  previousNewestTime: number | undefined,
  newestTime: number | undefined,
): Viewport | null {
  if (previousNewestTime === undefined || newestTime === undefined || newestTime <= previousNewestTime) return null;
  if (!isTimeInViewport(viewport, previousNewestTime)) return null;
  const shift = newestTime - previousNewestTime;
  return { ...viewport, startTime: viewport.startTime + shift, endTime: viewport.endTime + shift };
}

const HALF_BAR = 0.5;

/** Free space a cleared newest candle keeps from the price axis, in pixels. */
export const NEWEST_CANDLE_AXIS_GAP = 8;

/** Most of a view that clearing the axis may leave empty, so a sliver of a chart still shows candles. */
const MAX_CLEAR_SHARE = 0.5;

/**
 * The share of a web view the newest candle must stay out of to be clear of the price axis, which
 * candles are drawn under. Undefined where a host has not asked for it (`keepNewestCandleClearOfPriceAxis`):
 * every placement below is then the usual one.
 */
export function resolvePriceAxisClearShare(priceAxisWidth: number, timeWidth: number): number | undefined {
  if (!(timeWidth > 0) || !(priceAxisWidth >= 0)) return undefined;
  return Math.min(MAX_CLEAR_SHARE, (priceAxisWidth + NEWEST_CANDLE_AXIS_GAP) / timeWidth);
}

/**
 * The same bars from the same left edge, with a wider gap after the newest where `clearShare` needs one.
 * The zoom it ends on is the one `createLiveEdgeViewScale` reopens at.
 */
function widenLiveEdgeGap(viewport: Viewport, newestTime: number, intervalMs: number, clearShare: number): Viewport {
  const shown = newestTime - viewport.startTime;
  const gap = (clearShare * shown + HALF_BAR * intervalMs) / (1 - clearShare);
  return { ...viewport, endTime: Math.max(viewport.endTime, newestTime + gap) };
}

/** The same zoom moved right until the newest candle is clear of the axis, or the viewport itself. */
export function shiftNewestCandleClear(
  viewport: Viewport,
  newestTime: number,
  intervalMs: number,
  clearShare: number,
): Viewport {
  const span = viewport.endTime - viewport.startTime;
  const missing = newestTime + clearShare * span + HALF_BAR * intervalMs - viewport.endTime;
  // Under a hundredth of a bar is rounding, not a candle under the axis.
  if (missing <= intervalMs / 100) return viewport;
  return { ...viewport, startTime: viewport.startTime + missing, endTime: viewport.endTime + missing };
}

/**
 * `visibleBarCount` candles ending at the newest bar with the fresh-load right
 * padding and a fitted axis. A restore that keeps only the zoom lands here.
 */
export function createLiveEdgeViewScale(visibleBarCount: number, clearShare?: number): ViewScaleState {
  const usual = (visibleBarCount * LIVE_EDGE_RIGHT_PADDING) / (1 + LIVE_EDGE_RIGHT_PADDING);
  return {
    visibleBarCount,
    rightOffsetBars: clearShare === undefined ? usual : Math.max(usual, visibleBarCount * clearShare + HALF_BAR),
    pricePaddingTop: DEFAULT_VIEW_SCALE_PRICE_PADDING,
    pricePaddingBottom: DEFAULT_VIEW_SCALE_PRICE_PADDING,
  };
}

/**
 * The window a first load or a reset opens on. Sparse seconds bars span far more than
 * `DEFAULT_VISIBLE_BARS` slots, so sub-minute charts count interval slots (TEAL-847).
 */
export function defaultViewport(bars: Bar[], intervalMs: number, clearShare?: number): Viewport {
  if (!isSubMinuteIntervalMs(intervalMs) || bars.length === 0) {
    const viewport = TealchartRenderer.calculateViewport(bars);
    return clearShare === undefined || bars.length === 0
      ? viewport
      : widenLiveEdgeGap(viewport, bars[bars.length - 1].time, intervalMs, clearShare);
  }
  return restoreViewport(createLiveEdgeViewScale(TealchartRenderer.DEFAULT_VISIBLE_BARS, clearShare), bars, intervalMs);
}

/**
 * Share of the plot left empty right of the newest candle when the chart places it
 * (first load, refocus, last-resort recentre). Centred by default (AGT-104); a host
 * can shrink it (TEAL-145).
 */
export const DEFAULT_LIVE_EDGE_RIGHT_MARGIN = 0.5;
const MAX_LIVE_EDGE_RIGHT_MARGIN = 0.9;

/** A host's margin clamped to [0, 0.9]; anything not a finite number is the default. */
export function resolveLiveEdgeRightMargin(rightMargin: number | undefined): number {
  if (rightMargin === undefined || !Number.isFinite(rightMargin)) return DEFAULT_LIVE_EDGE_RIGHT_MARGIN;
  return Math.min(MAX_LIVE_EDGE_RIGHT_MARGIN, Math.max(0, rightMargin));
}

/** `visibleBarCount` candles with the newest `rightMargin` of the width from the right edge and a fitted axis. */
export function createNewestCandleViewScale(
  visibleBarCount: number,
  rightMargin: number = DEFAULT_LIVE_EDGE_RIGHT_MARGIN,
): ViewScaleState {
  return {
    visibleBarCount,
    rightOffsetBars: visibleBarCount * resolveLiveEdgeRightMargin(rightMargin),
    pricePaddingTop: DEFAULT_VIEW_SCALE_PRICE_PADDING,
    pricePaddingBottom: DEFAULT_VIEW_SCALE_PRICE_PADDING,
  };
}

/**
 * Where a market change (symbol, timeframe or both) lands, captured from what is on
 * screen: the visible window, the newest bar drawn and the interval those bars are on,
 * whichever market they belong to (AGT-416). The bar count in view is kept, so the
 * bar spacing in pixels is too. At the live edge the intent is the newest candle's
 * offset from the right edge, in bar widths, so the same pixels; scrolled back, the
 * rightmost visible TIME. The scroll position is never carried as a count of bars.
 */
export interface MarketSwitchPlacement {
  /**
   * A window the user picked (a layout), on the market and timeframe it was saved on:
   * restored where it was saved, never recentred, since its history is requested.
   * `savedPrice` is its price range, applied only while auto scale is off. Any later
   * market switch drops the whole marker (`withoutLayout`).
   */
  layout?: { savedPrice?: { max: number; min: number } };
  rightEdge: { kind: 'newest'; offsetBars: number } | { kind: 'time'; time: number };
  visibleBarCount: number;
}

/** A picked layout's window, queued for the load of the timeframe it was saved on. */
export function createLayoutPlacement(
  viewport: Viewport,
  intervalMs: number,
  { keepPrice }: { keepPrice: boolean },
): MarketSwitchPlacement {
  return {
    layout: keepPrice ? { savedPrice: { max: viewport.priceMax, min: viewport.priceMin } } : {},
    rightEdge: { kind: 'time', time: viewport.endTime },
    visibleBarCount: (viewport.endTime - viewport.startTime) / (intervalMs || 1),
  };
}

/** The viewport a restore landed on, with a picked layout's saved price range when auto scale is off. */
export function applyLayoutSavedPrice(
  viewport: Viewport,
  placement: MarketSwitchPlacement | null,
  autoScaleEnabled: boolean,
): Viewport {
  const savedPrice = placement?.layout?.savedPrice;
  return savedPrice && !autoScaleEnabled
    ? { ...viewport, priceMin: savedPrice.min, priceMax: savedPrice.max }
    : viewport;
}

/**
 * The same window carried to another market or timeframe: an ordinary placement. Its saved
 * price range belongs to the layout's market (AGT-147), and the recentre exemption to the
 * layout's timeframe: a 60m layout 2,000h back carried to 1m opened 120,000 bars back.
 */
export function withoutLayout({ layout: _layout, ...placement }: MarketSwitchPlacement): MarketSwitchPlacement {
  return placement;
}

export function captureMarketSwitchPlacement(
  viewport: Viewport,
  bars: readonly Bar[],
  intervalMs: number,
): MarketSwitchPlacement | null {
  const newest = bars[bars.length - 1];
  if (!newest || !(intervalMs > 0)) return null;
  return {
    rightEdge: isViewportAtLiveEdge(viewport, bars)
      ? { kind: 'newest', offsetBars: (viewport.endTime - newest.time) / intervalMs }
      : { kind: 'time', time: viewport.endTime },
    visibleBarCount: (viewport.endTime - viewport.startTime) / intervalMs,
  };
}

/**
 * The view scale the new interval's bars restore from. A scrolled-back time more
 * than one capped backfill before the loaded page is the one case that recentres
 * on the newest candle instead: the chart would sit empty while paging reached it.
 */
export function resolveMarketSwitchViewScale(
  placement: MarketSwitchPlacement,
  bars: readonly Bar[],
  intervalMs: number,
  rightMargin: number = DEFAULT_LIVE_EDGE_RIGHT_MARGIN,
): ViewScaleState {
  const { rightEdge, visibleBarCount } = placement;
  const centred = createNewestCandleViewScale(visibleBarCount, rightMargin);
  if (rightEdge.kind === 'newest') return { ...centred, rightOffsetBars: rightEdge.offsetBars };
  const newest = bars[bars.length - 1];
  const earliest = bars[0];
  if (!newest || !earliest) return centred;
  if (!placement.layout && rightEdge.time < earliest.time - MAX_HISTORY_BACKFILL_BAR_COUNT * intervalMs) return centred;
  return { ...centred, rightOffsetBars: (rightEdge.time - newest.time) / intervalMs };
}
