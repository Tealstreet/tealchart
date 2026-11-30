import type { Bar, Viewport } from '../../types';
import type { NativeViewportRuntimeInput } from './useNativeViewportRuntime';

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useNativeViewportRuntime } from './useNativeViewportRuntime';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
  runOnUI: (callback: (...args: unknown[]) => unknown) => callback,
}));

vi.mock('../render/nativeProjection', () => ({
  createNativeChartProjection: ({ viewport }: { viewport: Viewport }) => ({
    viewport,
    timePerPixel: 1,
    getPricePerPixel: () => 1,
  }),
}));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.UTC(2026, 10, 21, 16, 40);

/** `count` bars ending at NOW, rising from `from` to `to`. */
function makeBars(count: number, intervalMs: number, from: number, to: number): Bar[] {
  return Array.from({ length: count }, (_, index) => {
    const price = from + ((to - from) * index) / (count - 1);
    return {
      time: NOW - (count - 1 - index) * intervalMs,
      open: price,
      high: price + 50,
      low: price - 50,
      close: price,
      volume: 10,
    };
  });
}

function shared<T>(value: T) {
  return { value } as { value: T };
}

interface Props {
  bars: Bar[];
  interval: string;
  symbol?: string;
}

function renderRuntime(initial: Props, autoScaleEnabled = true) {
  const priceAutoScale = { active: shared(autoScaleEnabled), bars: shared([]) };
  const rendered = renderHook(
    (props: Props) =>
      useNativeViewportRuntime({
        autoScaleEnabled,
        bars: props.bars,
        barsMatchRequestedData: props.bars.length > 0,
        frame: { contentWidth: 300, dimensions: { width: 360, height: 400 } },
        interval: props.interval,
        isLoading: false,
        loadedBarsInterval: props.interval,
        onViewportChange: vi.fn(),
        onRequestMoreBars: vi.fn(),
        panActive: shared(false),
        panMetrics: {
          intervalMs: shared(MINUTE),
          contentWidth: shared(300),
          timePerPixel: shared(1),
          pricePerPixel: shared(1),
        },
        panStartViewport: { startTime: shared(0), endTime: shared(1), priceMin: shared(0), priceMax: shared(1) },
        pinchActive: shared(false),
        priceAutoScale,
        priceScaleActive: shared(false),
        sharedViewport: { startTime: shared(0), endTime: shared(1), priceMin: shared(0), priceMax: shared(1) },
        symbol: props.symbol ?? 'BTC-PERP',
        timeScaleActive: shared(false),
        viewportSyncEpoch: shared(0),
      } as unknown as NativeViewportRuntimeInput),
    { initialProps: initial },
  );
  return { ...rendered, priceAutoScale };
}

function expectLiveEdgeFit(viewport: Viewport, bars: Bar[]) {
  const latest = bars[bars.length - 1]!;
  expect(viewport.startTime).toBeLessThanOrEqual(latest.time);
  expect(viewport.endTime).toBeGreaterThanOrEqual(latest.time);
  expectFittedWindow(viewport, bars);
}

function expectFittedWindow(viewport: Viewport, bars: Bar[]) {
  const visible = bars.filter((bar) => bar.time >= viewport.startTime && bar.time <= viewport.endTime);
  expect(visible.length).toBeGreaterThan(1);
  const low = Math.min(...visible.map((bar) => bar.low));
  const high = Math.max(...visible.map((bar) => bar.high));
  // The axis is fitted to the candles in view, not carried over from the old interval.
  expect(viewport.priceMin).toBeGreaterThan(low - (high - low));
  expect(viewport.priceMax).toBeLessThan(high + (high - low));
  expect(viewport.priceMin).toBeLessThanOrEqual(low);
  expect(viewport.priceMax).toBeGreaterThanOrEqual(high);
}

// AGT-147: a timeframe switch carried the old scroll position as a BAR COUNT and the
// old price padding, so a 1m view ~670 bars behind live opened 670 hours back on 1h,
// with no candles in the window and an axis fitted to the whole history (negative on HL).
// #1555 fixed that by landing every switch at the live edge. AGT-416 (Sam, 2026-11-30)
// replaced that rule: a view scrolled back keeps its rightmost visible TIME, so these
// cases now assert that window, with the same AGT-147 guards (candles in view, axis
// fitted, a hand-dragged axis not carried). The follow case starts at the live edge.
describe('native interval switch from a stale window (AGT-147)', () => {
  const oneMinute = makeBars(700, MINUTE, 55_000, 60_100);
  const oneHour = makeBars(720, HOUR, 90_000, 60_100);
  // The stale 1m window from a restored layout: 05:00-06:40Z while the live bar is 16:40Z.
  const staleWindow: Viewport = {
    startTime: oneMinute[0]!.time,
    endTime: oneMinute[100]!.time,
    priceMin: 55_000,
    priceMax: 56_500,
  };

  it('opens the new interval at the same rightmost time with candles in view and a fitted axis', () => {
    const { result, rerender } = renderRuntime({ bars: oneMinute, interval: '1' });
    act(() => {
      result.current.applyNativeViewport(staleWindow);
    });

    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: oneHour, interval: '60' }));

    expect(result.current.viewport.endTime).toBe(staleWindow.endTime);
    expectFittedWindow(result.current.viewport, oneHour);
  });

  it('does not carry a hand-dragged price axis into the new interval', () => {
    const { result, rerender } = renderRuntime({ bars: oneMinute, interval: '1' });
    // A vertical drag that threw the axis to +20,000...-60,000.
    act(() => {
      result.current.applyNativeViewport({ ...staleWindow, priceMin: -60_000, priceMax: 20_000 });
    });

    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: oneHour, interval: '60' }));

    expect(result.current.viewport.priceMin).toBeGreaterThan(0);
    expectFittedWindow(result.current.viewport, oneHour);
  });

  it('keeps the zoom: the same number of candles stays in view', () => {
    const { result, rerender } = renderRuntime({ bars: oneMinute, interval: '1' });
    act(() => {
      result.current.applyNativeViewport(staleWindow);
    });

    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: oneHour, interval: '60' }));

    const span = result.current.viewport.endTime - result.current.viewport.startTime;
    expect(span / HOUR).toBeCloseTo((staleWindow.endTime - staleWindow.startTime) / MINUTE, 4);
  });

  it('keeps following new bars after a switch from the live edge instead of freezing on the restored window', () => {
    const { result, rerender } = renderRuntime({ bars: oneMinute, interval: '1' });
    act(() => {
      result.current.applyNativeViewport({ ...staleWindow, startTime: NOW - 90 * MINUTE, endTime: NOW + 10 * MINUTE });
    });
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: oneHour, interval: '60' }));
    const before = result.current.viewport;

    const next = { ...oneHour[oneHour.length - 1]!, time: NOW + HOUR, high: 61_000, low: 60_500, close: 60_900 };
    act(() => rerender({ bars: [...oneHour, next], interval: '60' }));

    expect(result.current.viewport.endTime).toBeCloseTo(before.endTime + HOUR, 3);
    expect(result.current.viewport.priceMax).toBeGreaterThanOrEqual(61_000);
  });
});

// AGT-416 (Sam, 2026-11-30): switching to a LOWER timeframe pushed the newest candle off
// screen. A timeframe switch keeps the bar spacing (candles in view) and:
// - at the live edge, pivots on the newest candle: it keeps its offset from the right edge;
// - scrolled back, keeps the rightmost visible TIME at the right edge;
// - recentres on the newest candle only when one capped backfill cannot reach that time.
describe('native timeframe switch pivots on the newest candle or the visible time (AGT-416)', () => {
  const hours = makeBars(720, HOUR, 50_000, 60_000);
  const minutes = makeBars(700, MINUTE, 59_000, 60_000);

  function panTo(result: ReturnType<typeof renderRuntime>['result'], viewport: Viewport) {
    act(() => {
      result.current.beginNativeViewportInteraction();
      result.current.commitPanViewport(viewport);
      result.current.cancelNativeViewportInteraction();
    });
  }

  function switchTo(rerender: ReturnType<typeof renderRuntime>['rerender'], bars: Bar[], interval: string) {
    act(() => rerender({ bars: [], interval }));
    act(() => rerender({ bars, interval }));
  }

  const barsInView = (viewport: Viewport, intervalMs: number) => (viewport.endTime - viewport.startTime) / intervalMs;
  const rightOffsetBars = (viewport: Viewport, bars: Bar[], intervalMs: number) =>
    (viewport.endTime - bars[bars.length - 1]!.time) / intervalMs;

  it.each([
    ['higher to lower', hours, '60', HOUR, minutes, '1', MINUTE],
    ['lower to higher', minutes, '1', MINUTE, hours, '60', HOUR],
  ] as const)(
    'keeps the newest candle at its offset from the right edge (%s)',
    (_, from, fromInterval, fromMs, to, toInterval, toMs) => {
      const { result, rerender } = renderRuntime({ bars: [...from], interval: fromInterval });
      const newest = from[from.length - 1]!.time;
      panTo(result, { startTime: newest - 50 * fromMs, endTime: newest + 10 * fromMs, priceMin: 1, priceMax: 2 });

      switchTo(rerender, [...to], toInterval);

      expect(barsInView(result.current.viewport, toMs)).toBeCloseTo(60, 6);
      expect(rightOffsetBars(result.current.viewport, [...to], toMs)).toBeCloseTo(10, 6);
      expectLiveEdgeFit(result.current.viewport, [...to]);
    },
  );

  it.each([
    ['higher to lower', hours, '60', HOUR, minutes, '1', MINUTE],
    ['lower to higher', minutes, '1', MINUTE, hours, '60', HOUR],
  ] as const)(
    'keeps the rightmost visible time at the right edge when scrolled back (%s)',
    (_, from, fromInterval, fromMs, to, toInterval, toMs) => {
      const { result, rerender } = renderRuntime({ bars: [...from], interval: fromInterval });
      const rightEdge = NOW - 3 * HOUR;
      panTo(result, { startTime: rightEdge - 60 * fromMs, endTime: rightEdge, priceMin: 1, priceMax: 2 });

      switchTo(rerender, [...to], toInterval);

      expect(result.current.viewport.endTime).toBe(rightEdge);
      expect(barsInView(result.current.viewport, toMs)).toBeCloseTo(60, 6);
      const visible = to.filter((bar) => bar.time >= result.current.viewport.startTime && bar.time <= rightEdge);
      expect(visible.length).toBeGreaterThan(1);
      expect(result.current.viewport.priceMin).toBeLessThanOrEqual(Math.min(...visible.map((bar) => bar.low)));
      expect(result.current.viewport.priceMax).toBeGreaterThanOrEqual(Math.max(...visible.map((bar) => bar.high)));
    },
  );

  // Review of #1570: a second switch before the first one's bars arrive must carry the
  // first placement through, not re-measure an interval nothing was drawn on.
  const fiveMinutes = makeBars(700, 5 * MINUTE, 58_000, 60_000);
  function chainedSwitch(view: Viewport) {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    panTo(result, view);
    act(() => rerender({ bars: [], interval: '5' }));
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [...hours], interval: '60' }));
    return result;
  }

  it('keeps the rightmost visible time through 1m -> 5m -> 60m before any bars land', () => {
    const rightEdge = NOW - 200 * MINUTE;
    const result = chainedSwitch({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });

    expect(result.current.viewport.endTime).toBe(rightEdge);
    expect(barsInView(result.current.viewport, HOUR)).toBeCloseTo(60, 6);
  });

  it('keeps the newest candle at its offset through 1m -> 5m -> 60m before any bars land', () => {
    const newest = minutes[minutes.length - 1]!.time;
    const result = chainedSwitch({
      startTime: newest - 50 * MINUTE,
      endTime: newest + 10 * MINUTE,
      priceMin: 1,
      priceMax: 2,
    });

    expect(barsInView(result.current.viewport, HOUR)).toBeCloseTo(60, 6);
    expect(rightOffsetBars(result.current.viewport, [...hours], HOUR)).toBeCloseTo(10, 6);
  });

  it('keeps the first placement when the middle timeframe paints bars before the next switch', () => {
    const rightEdge = NOW - 200 * MINUTE;
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    panTo(result, { startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });
    act(() => rerender({ bars: [], interval: '5' }));
    act(() => rerender({ bars: [...fiveMinutes], interval: '5' }));
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [...hours], interval: '60' }));

    expect(result.current.viewport.endTime).toBe(rightEdge);
  });

  it('keeps a last-resort recentre following new bars with auto scale off', () => {
    const { result, rerender } = renderRuntime({ bars: [...hours], interval: '60' }, false);
    const rightEdge = NOW - 400 * HOUR;
    panTo(result, { startTime: rightEdge - 60 * HOUR, endTime: rightEdge, priceMin: 1, priceMax: 2 });
    switchTo(rerender, [...minutes], '1');
    const centred = result.current.viewport;

    const next = { ...minutes[minutes.length - 1]!, time: NOW + MINUTE };
    act(() => rerender({ bars: [...minutes, next], interval: '1' }));

    expect(result.current.viewport.endTime).toBe(centred.endTime + MINUTE);
  });

  it('recentres on the newest candle only when one backfill cannot reach the visible time', () => {
    const { result, rerender } = renderRuntime({ bars: [...hours], interval: '60' });
    const rightEdge = NOW - 400 * HOUR;
    panTo(result, { startTime: rightEdge - 60 * HOUR, endTime: rightEdge, priceMin: 1, priceMax: 2 });

    switchTo(rerender, [...minutes], '1');

    const viewport = result.current.viewport;
    expect(barsInView(viewport, MINUTE)).toBeCloseTo(60, 6);
    expect((viewport.startTime + viewport.endTime) / 2).toBe(NOW);
  });
});

// Review of #1570 (second BLOCK): every market change, symbol, timeframe or both, is
// placed from what is on screen: an anchor time when scrolled back, the newest candle's
// offset at the live edge. A symbol switch counted the scroll position in bars, which a
// quieter market (older newest bar) turns into a different time.
describe('native market switch placement (AGT-416)', () => {
  const minutes = makeBars(700, MINUTE, 59_000, 60_000);
  const hours = makeBars(720, HOUR, 50_000, 60_000);
  const quietMinutes = makeBars(700, MINUTE, 3_000, 3_100).map((bar) => ({ ...bar, time: bar.time - 30 * MINUTE }));

  function panTo(result: ReturnType<typeof renderRuntime>['result'], viewport: Viewport) {
    act(() => {
      result.current.beginNativeViewportInteraction();
      result.current.commitPanViewport(viewport);
      result.current.cancelNativeViewportInteraction();
    });
  }

  const scrolledBack = (rightEdge: number) => ({
    startTime: rightEdge - 60 * MINUTE,
    endTime: rightEdge,
    priceMin: 1,
    priceMax: 2,
  });
  const atEdge = () => {
    const newest = minutes[minutes.length - 1]!.time;
    return { startTime: newest - 50 * MINUTE, endTime: newest + 10 * MINUTE, priceMin: 1, priceMax: 2 };
  };

  function symbolThenTimeframe(view: Viewport) {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    panTo(result, view);
    act(() => rerender({ bars: [], interval: '1', symbol: 'ETH-PERP' }));
    act(() => rerender({ bars: [], interval: '60', symbol: 'ETH-PERP' }));
    act(() => rerender({ bars: [...hours], interval: '60', symbol: 'ETH-PERP' }));
    return result.current.viewport;
  }

  it('keeps the rightmost visible time through a symbol then a timeframe switch before any bars land', () => {
    const rightEdge = NOW - 200 * MINUTE;
    const viewport = symbolThenTimeframe(scrolledBack(rightEdge));

    expect(viewport.endTime).toBe(rightEdge);
    expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
  });

  it('keeps the newest candle at its offset through a symbol then a timeframe switch', () => {
    const viewport = symbolThenTimeframe(atEdge());

    expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
    expect((viewport.endTime - hours[hours.length - 1]!.time) / HOUR).toBeCloseTo(10, 6);
  });

  function switchSymbol(view: Viewport) {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    panTo(result, view);
    act(() => rerender({ bars: [], interval: '1', symbol: 'ETH-PERP' }));
    act(() => rerender({ bars: [...quietMinutes], interval: '1', symbol: 'ETH-PERP' }));
    return result.current.viewport;
  }

  it('keeps the rightmost visible time on a symbol switch while scrolled back', () => {
    const rightEdge = NOW - 200 * MINUTE;
    expect(switchSymbol(scrolledBack(rightEdge)).endTime).toBe(rightEdge);
  });

  it("follows the new symbol's newest candle on a symbol switch at the live edge", () => {
    const viewport = switchSymbol(atEdge());
    expect((viewport.endTime - quietMinutes[quietMinutes.length - 1]!.time) / MINUTE).toBeCloseTo(10, 6);
  });

  // Review of #1570 (third BLOCK): a picked layout on another timeframe committed its
  // window over the old timeframe's bars, and the switch then measured it in those bars.
  // The window is queued for the layout's own timeframe, and a symbol switch in the gap
  // keeps it.
  const saved = { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 1, priceMax: 2 };
  const fiveMinutesNow = makeBars(700, 5 * MINUTE, 58_000, 60_000);
  function pickLayout() {
    const rendered = renderRuntime({ bars: [...minutes], interval: '1' });
    act(() => {
      rendered.result.current.applyNativeViewport(saved, { fitPriceToBars: true, windowInterval: '60' });
    });
    return rendered;
  }

  it('lands a picked layout on another timeframe at its saved window', () => {
    const { result, rerender } = pickLayout();
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [...hours], interval: '60' }));

    expect(result.current.viewport.endTime).toBe(saved.endTime);
    expect((result.current.viewport.endTime - result.current.viewport.startTime) / HOUR).toBeCloseTo(60, 6);
  });

  it("keeps a picked layout's window through a symbol switch before its bars land", () => {
    const { result, rerender } = pickLayout();
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [], interval: '60', symbol: 'ETH-PERP' }));
    act(() => rerender({ bars: [...hours], interval: '60', symbol: 'ETH-PERP' }));

    expect(result.current.viewport.endTime).toBe(saved.endTime);
    expect((result.current.viewport.endTime - result.current.viewport.startTime) / HOUR).toBeCloseTo(60, 6);
  });

  // CodeRabbit on 4f4acc4f: the queued layout window lost its saved price range (auto
  // scale off) and could fall into the 1,500-bar market-switch recentre.
  it('lands a queued picked layout with auto scale off on its saved price range', () => {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' }, false);
    const priced = { ...saved, priceMin: 10, priceMax: 20 };
    act(() => {
      result.current.applyNativeViewport(priced, {
        autoScaleEnabled: false,
        fitPriceToBars: true,
        windowInterval: '60',
      });
    });
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [...hours], interval: '60' }));

    expect(result.current.viewport).toMatchObject(priced);
  });

  it('restores a queued picked layout far back in history at its saved window, never recentred', () => {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    const far = { startTime: NOW - 3060 * HOUR, endTime: NOW - 3000 * HOUR, priceMin: 1, priceMax: 2 };
    act(() => {
      result.current.applyNativeViewport(far, { fitPriceToBars: true, windowInterval: '60' });
    });
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [...hours], interval: '60' }));

    expect(result.current.viewport).toMatchObject({ startTime: far.startTime, endTime: far.endTime });
  });

  // Review of #1570 (fifth BLOCK): the pinned re-key kept the layout marker, so a window
  // carried off its own timeframe stayed exempt from the recentre.
  it('recentres a layout window carried to another timeframe that one backfill cannot reach', () => {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    act(() => {
      result.current.applyNativeViewport(
        { startTime: NOW - 2060 * HOUR, endTime: NOW - 2000 * HOUR, priceMin: 1, priceMax: 2 },
        { fitPriceToBars: true, windowInterval: '60' },
      );
    });
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [], interval: '5' }));
    act(() => rerender({ bars: [...fiveMinutesNow], interval: '5' }));

    const viewport = result.current.viewport;
    expect((viewport.endTime - viewport.startTime) / (5 * MINUTE)).toBeCloseTo(60, 6);
    expect((viewport.startTime + viewport.endTime) / 2).toBe(NOW);
  });

  // Review A on de2ea93d: native keeps the layout's auto scale off through a switch, so a
  // pinned layout re-keyed to another symbol landed on the previous market's prices.
  it("drops a pinned layout's saved price range when it is carried to another symbol", () => {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' }, false);
    act(() => {
      result.current.applyNativeViewport(
        { ...saved, priceMin: 10, priceMax: 20 },
        { autoScaleEnabled: false, fitPriceToBars: true, windowInterval: '60' },
      );
    });
    act(() => rerender({ bars: [], interval: '60' }));
    act(() => rerender({ bars: [], interval: '60', symbol: 'ETH-PERP' }));
    act(() => rerender({ bars: [...hours], interval: '60', symbol: 'ETH-PERP' }));

    expect(result.current.viewport.endTime).toBe(saved.endTime);
    expect(result.current.viewport.priceMax).toBeGreaterThan(20);
  });

  // CodeRabbit on 7b22494f: a pan after a picked layout's load failed is the user's newer
  // intent, so the next switch measures it instead of the pinned layout window.
  it('lets a pan after a failed layout load win the next switch', () => {
    const { result, rerender } = renderRuntime({ bars: [...minutes], interval: '1' });
    act(() => {
      result.current.applyNativeViewport(saved, { fitPriceToBars: true, windowInterval: '60' });
    });
    act(() => rerender({ bars: [], interval: '60' }));
    const panned = { startTime: NOW - 300 * MINUTE, endTime: NOW - 240 * MINUTE, priceMin: 1, priceMax: 2 };
    act(() => {
      result.current.beginNativeViewportInteraction();
      result.current.commitPanViewport(panned);
      result.current.cancelNativeViewportInteraction();
    });
    act(() => rerender({ bars: [], interval: '5' }));
    act(() => rerender({ bars: [...fiveMinutesNow], interval: '5' }));

    const viewport = result.current.viewport;
    expect(viewport.endTime).toBe(panned.endTime);
    expect((viewport.endTime - viewport.startTime) / (5 * MINUTE)).toBeCloseTo(60, 6);
  });
});
