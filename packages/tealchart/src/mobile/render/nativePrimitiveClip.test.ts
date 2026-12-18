import type { NativeVisibleBar } from './nativeVisibleBars';

import { describe, expect, it } from 'vitest';

import { isNativeCandleAt } from '../interaction/nativeCandleHitTest';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { createNativeRaisedSeriesClip } from './nativePrimitiveClip';

const shared = <T,>(value: T) => ({ value });
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 0, yMax: 100 }],
});
const sharedViewport = { startTime: shared(0), endTime: shared(1_000), priceMin: shared(0), priceMax: shared(100) };

describe('createNativeRaisedSeriesClip', () => {
  // A raised candle paints only where a tap on it hits, so it never covers the price-axis column.
  it('ends where the candle hit test ends: the main pane, before the price axis', () => {
    const clip = createNativeRaisedSeriesClip(frame);
    expect(clip).toEqual({
      x: frame.contentLeft,
      y: frame.mainPane.top,
      width: frame.priceAxisLeft - frame.contentLeft,
      height: frame.mainPane.height,
    });
    // A candle centred 2 px before the price axis, its 10 px body reaching across it (the time axis
    // runs under the price axis, so it could be drawn there).
    const bar = {
      time: ((frame.priceAxisLeft - 2 - frame.contentLeft) / frame.contentWidth) * 1_000,
      open: 0,
      high: 100,
      low: 0,
      close: 100,
      volume: 1,
      interval: 1_000,
      sourceIndex: 0,
      x: frame.priceAxisLeft - 2,
    } as NativeVisibleBar;
    const candles = { bars: [bar], liveMarket: '', liveTail: null };
    const y = frame.mainPane.top + frame.mainPane.height / 2;
    expect(isNativeCandleAt({ candles, frame, sharedViewport, x: clip.x + clip.width - 1, y })).toBe(true);
    expect(isNativeCandleAt({ candles, frame, sharedViewport, x: clip.x + clip.width, y })).toBe(false);
  });
});
