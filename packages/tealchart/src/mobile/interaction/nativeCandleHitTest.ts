import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeLiveTailBar } from '../render/nativeLiveTail';
import type { NativeViewportValues } from '../render/nativeSharedViewport';
import type { NativeVisibleBar } from '../render/nativeVisibleBars';

import { isPointOnCandle } from '../../interaction/plotInputLayers';
import { getNativeLiveTailVisibleBar } from '../render/nativeLiveTail';
import { isNativeMainPaneVisible, sharedPriceToNativeY, sharedTimeToNativeX } from '../render/nativeSharedViewport';
import { getNativeCandleWidth } from '../render/nativeVisibleBars';

/** The bars the canvas draws candles for, published for the tap gesture. */
export interface NativeCandleHitBars {
  bars: readonly NativeVisibleBar[];
  liveMarket: string;
}

/** The drawn candles: the visible bars, with the live tail over the newest one. */
export interface NativeCandleHitSource extends NativeCandleHitBars {
  liveTail: NativeLiveTailBar | null;
}

export function isNativeCandleAt({
  candles,
  frame,
  sharedViewport,
  x,
  y,
}: {
  candles: NativeCandleHitSource | undefined;
  frame: NativeChartFrame;
  sharedViewport: NativeViewportValues;
  x: number;
  y: number;
}): boolean {
  'worklet';
  if (!candles || !isNativeMainPaneVisible(frame)) return false;
  // Raised candles are clipped before the price axis and to the main pane, like their paint.
  if (x < frame.contentLeft || x >= frame.priceAxisLeft) return false;
  if (y < frame.mainPane.top || y >= frame.mainPane.top + frame.mainPane.height) return false;
  const viewportRange = sharedViewport.endTime.value - sharedViewport.startTime.value;
  for (let index = 0; index < candles.bars.length; index += 1) {
    const bar = getNativeLiveTailVisibleBar(candles.bars, index, candles.liveTail, candles.liveMarket);
    const hit = isPointOnCandle(x, y, {
      centerX: sharedTimeToNativeX(bar.time, sharedViewport, frame),
      bodyWidth: getNativeCandleWidth(bar.interval, viewportRange, frame.contentWidth),
      highY: sharedPriceToNativeY(bar.high, sharedViewport, frame),
      lowY: sharedPriceToNativeY(bar.low, sharedViewport, frame),
    });
    if (hit) return true;
  }
  return false;
}
