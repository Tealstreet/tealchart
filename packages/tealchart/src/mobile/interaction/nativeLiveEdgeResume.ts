import type { Bar, Viewport } from '../../types';

import { DEFAULT_LIVE_EDGE_RIGHT_MARGIN, resolveLiveEdgeRightMargin } from '../../viewport/liveEdge';

/**
 * How long after a return to the foreground the chart keeps checking whether the
 * newest bar is off screen. It covers the live-gap backfill's retry budget
 * (#1551), whose bars can land well after the first tick.
 */
export const NATIVE_REFOCUS_RECENTRE_WINDOW_MS = 150_000;

/** The same width with the newest bar `rightMargin` of it from the right edge; null with no bars. */
export function placeNativeViewportOnNewestBar(
  viewport: Viewport,
  bars: readonly Bar[],
  rightMargin: number = DEFAULT_LIVE_EDGE_RIGHT_MARGIN,
): Viewport | null {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const span = viewport.endTime - viewport.startTime;
  const endTime = last.time + span * resolveLiveEdgeRightMargin(rightMargin);
  return { ...viewport, startTime: endTime - span, endTime };
}
