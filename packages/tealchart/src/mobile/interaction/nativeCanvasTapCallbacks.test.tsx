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
const input = (): NativeCanvasTapCallbackInput => ({
  frame,
  crosshair: { visible: shared(false), x: shared(0), y: shared(0), dragOriginX: shared(0), dragOriginY: shared(0) },
  sharedViewport: { startTime: shared(0), endTime: shared(600), priceMin: shared(62_000), priceMax: shared(64_000) },
  barSlotGrid: createBarSlotGrid('1'),
  pricePrecision: 2,
  drawingPlacementEnabled: false,
  drawingCrosshairFallbackSuppressedUntilMs: shared(0),
  onDrawingPlacementTap: vi.fn(),
  onDrawingSelectionTap: vi.fn(),
  onClearTradeLineSelection: vi.fn(),
  onCanvasClick: vi.fn(),
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps exactly two native callback identities across 120 chart replacements and retires them on unmount', () => {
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
    act(() => retained.toggleCrosshairAt(150, 60));
    expect(current.crosshair.visible.value).toBe(true);
    expect(previous.crosshair.visible.value).toBe(reload > 0);
  }
  expect(identities.size).toBe(2);
  unmount();
  current.crosshair.visible.value = false;
  act(() => {
    retained.toggleCrosshairAt(150, 60);
    retained.offerToDrawings(150, 60);
  });
  expect(current.crosshair.visible.value).toBe(false);
  expect(current.onDrawingSelectionTap).not.toHaveBeenCalled();
});

it('keeps the deferred drawing claim ahead of the crosshair fallback and click', async () => {
  vi.useFakeTimers();
  const value = input();
  value.onDrawingSelectionTap = (_x, _y, claim) => setTimeout(claim, 0);
  const { result } = renderHook(() => useNativeCanvasTapCallbacks(value));
  act(() => result.current.offerToDrawings(150, 60));
  await act(() => vi.runAllTimersAsync());
  expect(value.crosshair.visible.value).toBe(false);
  expect(value.onCanvasClick).not.toHaveBeenCalled();
});
