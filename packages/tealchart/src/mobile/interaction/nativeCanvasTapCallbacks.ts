import type { NativeCanvasTapGestureInput } from './nativeTapGestures';

import { useMemo } from 'react';

import { snapPriceToTick } from '../../interaction/crosshairSnap';
import { resolvePlotTap } from '../../interaction/plotInputLayers';
import { toggleNativeCrosshair } from './nativeCrosshair';
import {
  isNativeCrosshairOverMainPane,
  nativeCrosshairYToPrice,
  resolveNativeCrosshairSnappedTime,
} from './nativeCrosshairContextMenu';
import { isNativeResetViewRevealTap } from './nativeResetViewButton';
import { useNativeCallback } from './useNativeCallback';

export interface NativeCanvasTapCallbacks {
  /** A plot tap with no label under it. `candle`: the UI thread found a candle at the point. */
  onPlotTap(x: number, y: number, candle: boolean): void;
}

export type NativeCanvasTapCallbackInput = Pick<
  NativeCanvasTapGestureInput,
  | 'crosshair'
  | 'frame'
  | 'sharedViewport'
  | 'barSlotGrid'
  | 'pricePrecision'
  | 'tradeLinesInFront'
  | 'drawingPlacementEnabled'
  | 'drawingSelectionEnabled'
  | 'drawingCrosshairFallbackSuppressedUntilMs'
  | 'drawingsClaimTapAt'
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
  tradeLinesInFront,
  drawingPlacementEnabled,
  drawingSelectionEnabled,
  drawingCrosshairFallbackSuppressedUntilMs,
  drawingsClaimTapAt,
  onDrawingPlacementTap,
  onDrawingSelectionTap,
  onClearTradeLineSelection,
  onCanvasClick,
  onTradeLayerTap,
}: NativeCanvasTapCallbackInput): NativeCanvasTapCallbacks {
  return {
    // The rest of the plot layer engine on native: a label under the finger was resolved on the UI
    // thread, so the drawings, candles and canvas are resolved here, where drawings hit-test.
    onPlotTap(x, y, candle) {
      if (!frame) return;
      const inFront = tradeLinesInFront !== false;
      const tap = resolvePlotTap(
        {
          drawingTool: drawingPlacementEnabled,
          label: false,
          drawing: drawingSelectionEnabled && drawingsClaimTapAt(x, y),
          candle,
        },
        inFront,
      );
      if (tap.tradeLinesInFront !== inFront) onTradeLayerTap?.(tap.tradeLinesInFront);
      if (tap.target === 'drawingTool') {
        onDrawingPlacementTap(x, y);
        return;
      }
      if (tap.target === 'drawing') {
        onDrawingSelectionTap(x, y);
        return;
      }
      // The reset reveal strip is the canvas's own affordance: it yields to every layer above and
      // only keeps the crosshair from toggling where the reset button reveals.
      if (tap.target !== 'canvas' || isNativeResetViewRevealTap(frame, x, y)) return;
      // A pane-maximize double tap that won suppresses its second tap's crosshair. Its onEnd runs
      // on the UI thread in the same touch-up as the tap's, before this queued JS call.
      if (Date.now() <= drawingCrosshairFallbackSuppressedUntilMs.value) return;
      onClearTradeLineSelection();
      toggleNativeCrosshair(crosshair, frame, x, y);
      if (!isNativeCrosshairOverMainPane(frame, y)) return;
      const time = resolveNativeCrosshairSnappedTime(frame, sharedViewport, x, barSlotGrid);
      const price = snapPriceToTick(nativeCrosshairYToPrice(y, sharedViewport, frame), pricePrecision);
      onCanvasClick(time, price);
    },
  };
}

// The native callbacks outlive a rebuilt gesture; only their refs may own its current frame.
export function useNativeCanvasTapCallbacks(input: NativeCanvasTapCallbackInput): NativeCanvasTapCallbacks {
  const onPlotTap = useNativeCallback(createNativeCanvasTapCallbacks(input).onPlotTap);
  return useMemo(() => ({ onPlotTap }), [onPlotTap]);
}
