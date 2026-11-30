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

import { DEFAULT_VIEW_SCALE_PRICE_PADDING } from './viewScale';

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

/**
 * `visibleBarCount` candles ending at the newest bar with the fresh-load right
 * padding and a fitted axis. A restore that keeps only the zoom lands here.
 */
export function createLiveEdgeViewScale(visibleBarCount: number): ViewScaleState {
  return {
    visibleBarCount,
    rightOffsetBars: (visibleBarCount * LIVE_EDGE_RIGHT_PADDING) / (1 + LIVE_EDGE_RIGHT_PADDING),
    pricePaddingTop: DEFAULT_VIEW_SCALE_PRICE_PADDING,
    pricePaddingBottom: DEFAULT_VIEW_SCALE_PRICE_PADDING,
  };
}
