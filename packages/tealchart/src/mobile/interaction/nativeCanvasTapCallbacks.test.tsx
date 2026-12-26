import type { SharedValue } from 'react-native-reanimated';
import type { NativeCanvasTapCallbackInput } from './nativeCanvasTapCallbacks';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { useNativeCanvasTapCallbacks } from './nativeCanvasTapCallbacks';

const shared = <T,>(value: T) => ({ value }) as SharedValue<T>;
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});
const input = (overrides: Partial<NativeCanvasTapCallbackInput> = {}): NativeCanvasTapCallbackInput => ({
  frame,
  crosshair: { visible: shared(false), x: shared(0), y: shared(0), dragOriginX: shared(0), dragOriginY: shared(0) },
  sharedViewport: { startTime: shared(0), endTime: shared(600), priceMin: shared(62_000), priceMax: shared(64_000) },
  barSlotGrid: createBarSlotGrid('1'),
  pricePrecision: 2,
  tradeLinesInFront: true,
  drawingPlacementEnabled: false,
  drawingSelectionEnabled: true,
  drawingCrosshairFallbackSuppressedUntilMs: shared(0),
  drawingsClaimTapAt: () => false,
  onDrawingPlacementTap: vi.fn(),
  onDrawingSelectionTap: vi.fn(),
  onClearTradeLineSelection: vi.fn(),
  onCanvasClick: vi.fn(),
  onResetViewReveal: vi.fn(),
  onTradeLayerTap: vi.fn(),
  ...overrides,
});

const press = { sequence: 1, x: 0, y: 0 };

afterEach(() => {
  cleanup();
});

it('keeps one native callback identity across 120 chart replacements and retires it on unmount', () => {
  let current = input();
  const { result, rerender, unmount } = renderHook((value) => useNativeCanvasTapCallbacks(value), {
    initialProps: current,
  });
  const retained = result.current;
  const identities = new Set(Object.values(retained));
  for (let reload = 0; reload < 120; reload++) {
    const previous = current;
    current = input();
    rerender(current);
    Object.values(result.current).forEach((callback) => identities.add(callback));
    act(() => retained.onPlotTap(150, 60, false, press));
    expect(current.crosshair.visible.value).toBe(true);
    expect(previous.crosshair.visible.value).toBe(reload > 0);
  }
  expect(identities.size).toBe(1);
  unmount();
  current.crosshair.visible.value = false;
  act(() => retained.onPlotTap(150, 60, false, press));
  expect(current.crosshair.visible.value).toBe(false);
});

// The native half of the plot input layer engine: each target runs its own handler and nothing else.
it.each([
  ['an armed drawing tool takes the tap', { drawingPlacementEnabled: true, drawingSelectionEnabled: false }, false, 'placement'],
  ['a drawing takes the tap', { drawingsClaimTapAt: () => true }, false, 'selection'],
  ['a drawing over a candle takes the tap', { drawingsClaimTapAt: () => true }, true, 'selection'],
  ['raised candles cover a drawing', { drawingsClaimTapAt: () => true, tradeLinesInFront: false }, true, 'none'],
  ['a candle alone raises candles', {}, true, 'raise'],
  ['empty canvas toggles the crosshair and clicks', {}, false, 'canvas'],
] as const)('%s', (_name, overrides, candle, expected) => {
  const value = input(overrides as Partial<NativeCanvasTapCallbackInput>);
  const { result } = renderHook(() => useNativeCanvasTapCallbacks(value));
  act(() => result.current.onPlotTap(150, 60, candle, press));
  expect(value.onDrawingPlacementTap).toHaveBeenCalledTimes(expected === 'placement' ? 1 : 0);
  expect(value.onDrawingSelectionTap).toHaveBeenCalledTimes(expected === 'selection' ? 1 : 0);
  expect(value.onTradeLayerTap).toHaveBeenCalledTimes(expected === 'raise' ? 1 : 0);
  if (expected === 'raise') expect(value.onTradeLayerTap).toHaveBeenCalledWith(false);
  expect(value.crosshair.visible.value).toBe(expected === 'canvas');
  expect(value.onCanvasClick).toHaveBeenCalledTimes(expected === 'canvas' ? 1 : 0);
});

it('reveals the reset button from a canvas tap in its strip, instead of the crosshair', () => {
  const value = input();
  const { result } = renderHook(() => useNativeCanvasTapCallbacks(value));
  act(() => result.current.onPlotTap(110, 100, false, press));
  expect(value.onResetViewReveal).toHaveBeenCalledTimes(1);
  expect(value.crosshair.visible.value).toBe(false);
  expect(value.onCanvasClick).not.toHaveBeenCalled();
});

// The strip is the canvas's affordance, so every layer above it keeps its tap there (CodeRabbit #1646).
it.each([
  ['a drawing', { drawingsClaimTapAt: () => true }, false],
  ['a candle', {}, true],
] as const)('leaves the reset button hidden when %s in the strip claims the tap', (_name, overrides, candle) => {
  const value = input(overrides as Partial<NativeCanvasTapCallbackInput>);
  const { result } = renderHook(() => useNativeCanvasTapCallbacks(value));
  act(() => result.current.onPlotTap(110, 100, candle, press));
  expect(value.onResetViewReveal).not.toHaveBeenCalled();
});
