import type { NativeCanvasTapGestureInput } from './nativeTapGestures';

import { useMemo } from 'react';

import { runOnJS } from 'react-native-worklets';

import { snapPriceToTick } from '../../interaction/crosshairSnap';
import { toggleNativeCrosshair } from './nativeCrosshair';
import {
  isNativeCrosshairOverMainPane,
  nativeCrosshairYToPrice,
  resolveNativeCrosshairSnappedTime,
} from './nativeCrosshairContextMenu';
import { useNativeCallback } from './useNativeCallback';

export interface NativeCanvasTapCallbacks {
  toggleCrosshairAt(x: number, y: number): void;
  offerToDrawings(x: number, y: number): void;
}

export type NativeCanvasTapCallbackInput = Pick<
  NativeCanvasTapGestureInput,
  | 'crosshair'
  | 'frame'
  | 'sharedViewport'
  | 'barSlotGrid'
  | 'pricePrecision'
  | 'drawingPlacementEnabled'
  | 'drawingCrosshairFallbackSuppressedUntilMs'
  | 'onDrawingPlacementTap'
  | 'onDrawingSelectionTap'
  | 'onClearTradeLineSelection'
  | 'onCanvasClick'
  | 'onTradeLayerTap'
>;

export function createNativeCanvasTapCallbacks({
  crosshair,
  frame,
  sharedViewport,
  barSlotGrid,
  pricePrecision,
  drawingPlacementEnabled,
  drawingCrosshairFallbackSuppressedUntilMs,
  onDrawingPlacementTap,
  onDrawingSelectionTap,
  onClearTradeLineSelection,
  onCanvasClick,
  onTradeLayerTap,
}: NativeCanvasTapCallbackInput): NativeCanvasTapCallbacks {
  const toggleCrosshairAt = (x: number, y: number) => {
    if (frame) toggleNativeCrosshair(crosshair, frame, x, y);
  };
  return {
    toggleCrosshairAt,
    offerToDrawings(x, y) {
      if (!frame) return;
      if (drawingPlacementEnabled) {
        onDrawingPlacementTap(x, y);
        return;
      }
      let claimed = false;
      onDrawingSelectionTap(x, y, () => {
        claimed = true;
      });
      setTimeout(() => {
        if (claimed || Date.now() <= drawingCrosshairFallbackSuppressedUntilMs.value) return;
        onClearTradeLineSelection();
        toggleCrosshairAt(x, y);
        if (!isNativeCrosshairOverMainPane(frame, y)) return;
        if (x >= frame.contentLeft && x < frame.priceAxisLeft) onTradeLayerTap?.(false);
        const time = resolveNativeCrosshairSnappedTime(frame, sharedViewport, x, barSlotGrid);
        const price = snapPriceToTick(nativeCrosshairYToPrice(y, sharedViewport, frame), pricePrecision);
        runOnJS(onCanvasClick)(time, price);
      }, 0);
    },
  };
}

// The native callbacks outlive a rebuilt gesture; only their refs may own its current frame.
export function useNativeCanvasTapCallbacks(input: NativeCanvasTapCallbackInput): NativeCanvasTapCallbacks {
  const callbacks = createNativeCanvasTapCallbacks(input);
  const toggleCrosshairAt = useNativeCallback(callbacks.toggleCrosshairAt);
  const offerToDrawings = useNativeCallback(callbacks.offerToDrawings);
  return useMemo(() => ({ toggleCrosshairAt, offerToDrawings }), [toggleCrosshairAt, offerToDrawings]);
}
