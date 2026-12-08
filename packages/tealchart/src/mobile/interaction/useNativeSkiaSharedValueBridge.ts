import type { DerivedValue, SharedValue } from 'react-native-reanimated';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeLiveLastTradeSharedValue } from '../render/nativeLiveTail';
import type { NativeChartProjection } from '../render/nativeProjection';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeBracketDragInteractionState, NativeOrderDragInteractionState } from './nativeOemsDragState';
import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';

import { useLayoutEffect, useMemo } from 'react';

import { useDerivedValue, useSharedValue } from 'react-native-reanimated';

import {
  createNativeInteractionGeometryPublisher,
  syncNativePriceAxisTagSources,
} from './nativeInteractionSharedValues';
import { clearNativeBracketDragState, clearNativeOrderDragState } from './nativeOemsDragState';
import {
  EMPTY_NATIVE_TRADE_LABEL_LAYOUT,
  getNativeTradeLinePriceScale,
  resolveHeldNativePriceAxisTagCenters,
  resolveNativePriceAxisTagCenters,
} from './nativeTradeLineHitTest';

export interface NativeSkiaSharedValueBridgeInput {
  bracketDragState: NativeBracketDragInteractionState;
  frame: NativeChartFrame | null;
  hasDataViewport: boolean;
  liveLastTrade?: NativeLiveLastTradeSharedValue;
  orderDragState: NativeOrderDragInteractionState;
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  priceAxisTagHeight: number;
  priceAxisTagSources: NativePriceAxisTagSource[];
  sharedPriceAxisTagSources: SharedValue<NativePriceAxisTagSource[]>;
  sharedViewport: NativeViewportSharedValues;
  /** The projection a data load holds the canvas on, or null while it draws from the shared viewport. */
  staticProjection: NativeChartProjection | null;
  syncNativeOemsDragStateForSnapshot: () => void;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineGeometries: readonly NativeTradeLineGeometry[];
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
}

export interface NativeSkiaSharedValueBridge {
  resolvedPriceAxisTags: DerivedValue<NativeResolvedPriceAxisTag[]>;
  /** The scale trade labels are drawn on and their axis tags as drawn; every label hit test reads this. */
  tradeLabelLayout: DerivedValue<NativeTradeLabelLayout>;
  /** The same layout as a plain value while a static projection holds, for the static draw branch. */
  staticTradeLabelLayout: NativeTradeLabelLayout | null;
  /** The layout revision the canvas draws, written in a layout effect; see isNativeTradeLabelLayoutSettling. */
  drawnTradeLabelLayoutRevision: SharedValue<number>;
  /** Publishes drag zones, action zones and hit rows for these geometries, writing only what changed. */
  syncInteractionGeometry: (geometries: readonly NativeTradeLineGeometry[]) => void;
}

let nextNativeTradeLabelLayoutRevision = 0;

export function useNativeSkiaSharedValueBridge({
  bracketDragState,
  frame,
  hasDataViewport,
  liveLastTrade,
  orderDragState,
  orderDragZones,
  priceAxisTagHeight,
  priceAxisTagSources,
  sharedPriceAxisTagSources,
  sharedViewport,
  staticProjection,
  syncNativeOemsDragStateForSnapshot,
  tradeLineActionZones,
  tradeLineGeometries,
  tradeLineRows,
}: NativeSkiaSharedValueBridgeInput): NativeSkiaSharedValueBridge {
  const interactionPublisher = useMemo(
    () =>
      createNativeInteractionGeometryPublisher({
        orderDragZones,
        actionZones: tradeLineActionZones,
        rows: tradeLineRows,
      }),
    [orderDragZones, tradeLineActionZones, tradeLineRows],
  );
  const resolvedPriceAxisTags = useDerivedValue(() =>
    hasDataViewport && frame
      ? resolveNativePriceAxisTagCenters({
          priceAxisTagSources: sharedPriceAxisTagSources.value,
          sharedViewport,
          frame,
          orderDragState,
          bracketDragState,
          liveLastTrade: liveLastTrade?.value,
          priceAxisTagHeight,
        })
      : [],
  );
  // The static draw branch is all plain values: it draws every label on its line on the held
  // scale, and every axis tag where the held tag stack puts it. The hit tests read these same
  // values (TEAL-220), so a tag stays a way to an order covered at the same price (TEAL-272).
  const staticTradeLabelLayout = useMemo((): NativeTradeLabelLayout | null => {
    if (!staticProjection || !frame) return null;
    const staticPriceScale = getNativeTradeLinePriceScale(staticProjection);
    return {
      axisTags: resolveHeldNativePriceAxisTagCenters({ priceAxisTagSources, staticPriceScale, sharedViewport, frame }),
      staticPriceScale,
    };
  }, [frame, priceAxisTagSources, sharedViewport, staticProjection]);
  // A new revision each time the canvas switches layout: held to live, live to held,
  // or one held layout to the next. Live frames between switches share one.
  const layoutRevision = useMemo(() => {
    nextNativeTradeLabelLayoutRevision += 1;
    return nextNativeTradeLabelLayoutRevision;
  }, [staticTradeLabelLayout]);
  const drawnTradeLabelLayoutRevision = useSharedValue(layoutRevision);
  useLayoutEffect(() => {
    drawnTradeLabelLayoutRevision.value = layoutRevision;
  }, [drawnTradeLabelLayoutRevision, layoutRevision]);
  const tradeLabelLayout = useDerivedValue((): NativeTradeLabelLayout => {
    if (staticTradeLabelLayout) return { ...staticTradeLabelLayout, revision: layoutRevision };
    // Labels draw on their lines; only the axis tags move, and their hit rows follow them.
    const live =
      hasDataViewport && frame
        ? { axisTags: resolvedPriceAxisTags.value, staticPriceScale: null }
        : EMPTY_NATIVE_TRADE_LABEL_LAYOUT;
    return { ...live, revision: layoutRevision };
  });

  useLayoutEffect(() => {
    if (!hasDataViewport) {
      interactionPublisher.syncGeometry([]);
      syncNativePriceAxisTagSources({ target: sharedPriceAxisTagSources, sources: [] });
      clearNativeOrderDragState(orderDragState);
      clearNativeBracketDragState(bracketDragState);
      return;
    }
    interactionPublisher.syncGeometry(tradeLineGeometries);
    syncNativeOemsDragStateForSnapshot();
  }, [
    hasDataViewport,
    bracketDragState,
    orderDragState,
    interactionPublisher,
    sharedPriceAxisTagSources,
    syncNativeOemsDragStateForSnapshot,
    tradeLineGeometries,
  ]);

  useLayoutEffect(() => {
    if (!hasDataViewport) return;
    syncNativePriceAxisTagSources({ target: sharedPriceAxisTagSources, sources: priceAxisTagSources });
  }, [hasDataViewport, priceAxisTagSources, sharedPriceAxisTagSources]);

  return {
    resolvedPriceAxisTags,
    tradeLabelLayout,
    staticTradeLabelLayout,
    drawnTradeLabelLayoutRevision,
    syncInteractionGeometry: interactionPublisher.syncGeometry,
  };
}
