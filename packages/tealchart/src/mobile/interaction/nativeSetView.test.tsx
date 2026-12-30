import type { Bar } from '../../types';
import type { NativeViewportRuntimeInput } from './useNativeViewportRuntime';

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useNativeViewportRuntime } from './useNativeViewportRuntime';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
  runOnUI: (callback: (...args: unknown[]) => unknown) => callback,
}));

const MINUTE = 60_000;

function makeBars(count: number, first = 1): Bar[] {
  return Array.from({ length: count - first + 1 }, (_, offset) => offset + first).map((index) => ({
    time: index * MINUTE,
    open: 100 + index,
    high: 102 + index,
    low: 98 + index,
    close: 101 + index,
    volume: 10,
  }));
}

const shared = <T,>(value: T) => ({ value });
const at = (from: number, to: number) => ({ startTime: from * MINUTE, endTime: to * MINUTE });

function renderRuntime(bars: Bar[]) {
  const input = {
    autoScaleEnabled: true,
    frame: null,
    isLoading: false,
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
    priceAutoScale: { active: shared(true), bars: shared([]) },
    priceScaleActive: shared(false),
    sharedViewport: { startTime: shared(0), endTime: shared(1), priceMin: shared(0), priceMax: shared(1) },
    timeScaleActive: shared(false),
    viewportSyncEpoch: shared(0),
  };
  const initialProps = { bars, interval: '1', loadedBarsInterval: '1', symbol: 'BTCUSDT' };
  const hook = renderHook(
    (props: typeof initialProps) =>
      useNativeViewportRuntime({
        ...input,
        ...props,
        barsMatchRequestedData: props.bars.length > 0 && props.loadedBarsInterval === props.interval,
      } as unknown as NativeViewportRuntimeInput),
    { initialProps },
  );
  return { ...hook, initialProps, input };
}

describe('setting the native view', () => {
  it('shows exactly the view, in the shared viewport too, and says it came from setView', () => {
    const { input, result } = renderRuntime(makeBars(400));
    input.onViewportChange.mockClear();
    const view = { ...at(100, 160), priceMin: 150, priceMax: 400 };
    act(() => {
      expect(result.current.setNativeView(view)).toBe(true);
    });

    expect(result.current.viewport).toEqual(view);
    expect(input.sharedViewport.startTime.value).toBe(view.startTime);
    expect(input.sharedViewport.priceMax.value).toBe(view.priceMax);
    expect(input.onViewportChange.mock.calls).toEqual([[view, { origin: 'program', fromSetView: true }]]);
  });

  it('holds a set price range through bars changes, and hands it back to auto scale', () => {
    const { initialProps, input, rerender, result } = renderRuntime(makeBars(400));
    const view = { ...at(350, 410), priceMin: 100, priceMax: 900 };
    act(() => void result.current.setNativeView(view));

    rerender({ ...initialProps, bars: makeBars(401) });
    expect(result.current.viewport).toEqual(view);
    expect(input.priceAutoScale.active.value).toBe(false);

    act(() => void result.current.setNativeView(at(350, 410)));
    expect(input.priceAutoScale.active.value).toBe(true);
    expect(result.current.viewport.priceMax).toBeLessThan(600);
    expect(result.current.viewport.priceMax).toBeGreaterThan(503);
  });

  it('leaves an axis the user scaled by hand alone when a held price range is given back', () => {
    const { input, result } = renderRuntime(makeBars(400));
    act(() => void result.current.setNativeView({ ...at(350, 410), priceMin: 100, priceMax: 900 }));
    act(() => {
      input.priceScaleActive.value = true;
      result.current.beginNativeViewportInteraction();
      input.priceScaleActive.value = false;
      result.current.commitPanViewport({ ...at(350, 410), priceMin: 200, priceMax: 800 });
    });
    act(() => void result.current.setNativeView(at(340, 400)));
    expect(result.current.viewport).toMatchObject({ priceMin: 200, priceMax: 800 });
  });

  it('asks for the history a view needs and stays put while it arrives', () => {
    const { initialProps, input, rerender, result } = renderRuntime(makeBars(1_000, 600));
    const view = { ...at(100, 160), priceMin: 150, priceMax: 400 };
    act(() => void result.current.setNativeView(view));
    expect(input.onRequestMoreBars).toHaveBeenCalledWith('left', expect.objectContaining({ requiredStartTime: view.startTime }));

    rerender({ ...initialProps, bars: makeBars(1_000, 50) });
    expect(result.current.viewport).toEqual(view);

    act(() => void result.current.setNativeView(at(5_000, 5_060)));
    expect(result.current.viewport).toMatchObject(at(5_000, 5_060));
  });

  it.each(['panActive', 'pinchActive', 'priceScaleActive', 'timeScaleActive'] as const)(
    'refuses while %s',
    (flag) => {
      const { input, result } = renderRuntime(makeBars(400));
      const before = result.current.viewport;
      input[flag].value = true;
      act(() => {
        expect(result.current.setNativeView(at(1, 2))).toBe(false);
      });
      expect(result.current.viewport).toEqual(before);
    },
  );

  it('waits for the bars of a timeframe that is still loading', () => {
    const { initialProps, input, rerender, result } = renderRuntime(makeBars(400));
    rerender({ ...initialProps, interval: '5' });
    const view = { ...at(200, 300), priceMin: 250, priceMax: 500 };
    act(() => void result.current.setNativeView(view));
    input.onViewportChange.mockClear();

    const fiveMinuteBars = makeBars(400).filter((bar) => bar.time % (5 * MINUTE) === 0);
    rerender({ ...initialProps, bars: fiveMinuteBars, interval: '5', loadedBarsInterval: '5' });

    expect(result.current.viewport).toEqual(view);
    expect(input.priceAutoScale.active.value).toBe(false);
    expect(input.onViewportChange.mock.calls.at(-1)).toEqual([view, { origin: 'program', fromSetView: true }]);
  });

  it.each([
    ['a range that overflows', { startTime: -1e308, endTime: 1e308 }],
    ['a range too large to cut', { startTime: 0, endTime: 1e300 }],
    ['a time no date has', { startTime: 8.64e15, endTime: 8.64e15 + MINUTE }],
    ['an empty range', at(5, 5)],
    ['a reversed range', at(5, 1)],
    ['a missing number', { startTime: Number.NaN, endTime: 5 }],
    ['half a price range', { ...at(1, 5), priceMin: 3 }],
    ['a flat price range', { ...at(1, 5), priceMin: 3, priceMax: 3 }],
    ['an endless price', { ...at(1, 5), priceMin: 0, priceMax: Number.POSITIVE_INFINITY }],
    ['a price no market has', { ...at(1, 5), priceMin: 0, priceMax: 1e16 }],
  ])('refuses %s and leaves the chart as it is', (_name, target) => {
    const { input, result } = renderRuntime(makeBars(400));
    const before = result.current.viewport;
    input.onViewportChange.mockClear();
    act(() => {
      expect(result.current.setNativeView(target)).toBe(false);
    });
    expect(result.current.viewport).toEqual(before);
    expect(input.priceAutoScale.active.value).toBe(true);
    expect(input.onViewportChange).not.toHaveBeenCalled();
  });
});
